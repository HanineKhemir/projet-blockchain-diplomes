// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/**
 * @title CertificateRegistry
 * @notice Registre d'empreintes de diplômes numériques : émission individuelle, émission par lot
 *         (racine de Merkle), vérification en lecture seule et révocation motivée.
 * @dev Aucun document ni donnée personnelle n'est stocké : seules l'empreinte SHA-256 du PDF
 *      (bytes32), les racines de Merkle et des métadonnées techniques sont publiées.
 *
 *      Rôles (OpenZeppelin AccessControl) :
 *        - DEFAULT_ADMIN_ROLE (« ADMIN ») : gère les autorisations (grantRole / revokeRole) ;
 *        - ISSUER_ROLE (« ISSUER ») : émet et révoque les diplômes.
 *
 *      Convention de l'arbre de Merkle (identique côté application, voir app/lib/merkle.mjs) :
 *        - feuille = keccak256(bytes.concat(keccak256(abi.encode(empreinteSha256)))) ;
 *          le double hachage empêche de faire passer un nœud interne (64 octets) pour une feuille ;
 *        - nœud interne = keccak256(min(a, b) ++ max(a, b)) : paires triées, donc la preuve
 *          ne transporte aucune indication gauche/droite (MerkleProof d'OpenZeppelin).
 */
contract CertificateRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    /// @notice Résultat d'une vérification.
    enum Status {
        Unknown, // 0 : aucune trace de cette empreinte (ou preuve de Merkle incorrecte)
        Valid, // 1 : empreinte enregistrée (ou appartenant à un lot) et non révoquée
        Revoked // 2 : empreinte identifiée et révoquée
    }

    /// @dev Diplôme émis individuellement. issuedAt != 0 sert d'indicateur d'existence.
    struct Certificate {
        address issuer;
        uint64 issuedAt;
    }

    /// @dev Lot (promotion) : seule la racine de Merkle est enregistrée.
    struct Batch {
        bytes32 merkleRoot;
        address issuer;
        uint64 issuedAt;
        uint32 size; // nombre de diplômes du lot (information, non vérifiable on-chain)
    }

    /// @dev Révocation d'une empreinte, qu'elle ait été émise seule ou dans un lot.
    struct Revocation {
        address revokedBy;
        uint64 revokedAt;
        string reason;
    }

    mapping(bytes32 docHash => Certificate) private _certificates;
    mapping(bytes32 batchId => Batch) private _batches;
    mapping(bytes32 docHash => Revocation) private _revocations;

    event CertificateIssued(bytes32 indexed docHash, address indexed issuer, uint64 issuedAt);
    event BatchIssued(bytes32 indexed batchId, bytes32 indexed merkleRoot, address indexed issuer, uint32 size, uint64 issuedAt);
    event CertificateRevoked(bytes32 indexed docHash, bytes32 indexed batchId, address indexed revokedBy, string reason, uint64 revokedAt);

    error InvalidHash();
    error CertificateAlreadyIssued(bytes32 docHash);
    error CertificateNotFound(bytes32 docHash);
    error CertificateAlreadyRevoked(bytes32 docHash);
    error BatchAlreadyIssued(bytes32 batchId);
    error BatchNotFound(bytes32 batchId);
    error InvalidMerkleProof();
    error EmptyReason();
    error EmptyBatch();

    /**
     * @param admin  compte recevant le rôle ADMIN (le déployeur dans notre déploiement)
     * @param issuer compte recevant le rôle ISSUER (compte du nœud Université) ; address(0) pour aucun
     */
    constructor(address admin, address issuer) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        if (issuer != address(0)) _grantRole(ISSUER_ROLE, issuer);
    }

    // ------------------------------------------------------------------ Émission

    /// @notice Émission individuelle : enregistre l'empreinte SHA-256 d'un diplôme.
    /// @dev Rejette une empreinte déjà émise (CertificateAlreadyIssued).
    function issueCertificate(bytes32 docHash) external onlyRole(ISSUER_ROLE) {
        if (docHash == bytes32(0)) revert InvalidHash();
        if (_certificates[docHash].issuedAt != 0) revert CertificateAlreadyIssued(docHash);
        _certificates[docHash] = Certificate({issuer: msg.sender, issuedAt: uint64(block.timestamp)});
        emit CertificateIssued(docHash, msg.sender, uint64(block.timestamp));
    }

    /// @notice Émission par lot : enregistre la racine de Merkle d'une promotion.
    /// @param batchId    identifiant du lot (keccak256 d'un libellé non personnel, ex. "GL5-2027")
    /// @param merkleRoot racine de l'arbre construit selon la convention décrite en tête de contrat
    /// @param size       nombre de diplômes du lot
    function issueBatch(bytes32 batchId, bytes32 merkleRoot, uint32 size) external onlyRole(ISSUER_ROLE) {
        if (batchId == bytes32(0) || merkleRoot == bytes32(0)) revert InvalidHash();
        if (size == 0) revert EmptyBatch();
        if (_batches[batchId].issuedAt != 0) revert BatchAlreadyIssued(batchId);
        _batches[batchId] = Batch({merkleRoot: merkleRoot, issuer: msg.sender, issuedAt: uint64(block.timestamp), size: size});
        emit BatchIssued(batchId, merkleRoot, msg.sender, size, uint64(block.timestamp));
    }

    // ------------------------------------------------------------------ Révocation

    /// @notice Révoque un diplôme émis individuellement, avec un motif tracé dans l'événement.
    function revokeCertificate(bytes32 docHash, string calldata reason) external onlyRole(ISSUER_ROLE) {
        if (_certificates[docHash].issuedAt == 0) revert CertificateNotFound(docHash);
        _revoke(docHash, bytes32(0), reason);
    }

    /// @notice Révoque UN diplôme d'un lot (et non le lot entier). La preuve de Merkle est exigée :
    ///         on ne peut révoquer qu'une empreinte appartenant réellement au lot.
    function revokeBatchCertificate(bytes32 batchId, bytes32 docHash, bytes32[] calldata proof, string calldata reason)
        external
        onlyRole(ISSUER_ROLE)
    {
        Batch storage b = _batches[batchId];
        if (b.issuedAt == 0) revert BatchNotFound(batchId);
        if (!MerkleProof.verifyCalldata(proof, b.merkleRoot, leafOf(docHash))) revert InvalidMerkleProof();
        _revoke(docHash, batchId, reason);
    }

    function _revoke(bytes32 docHash, bytes32 batchId, string calldata reason) private {
        if (bytes(reason).length == 0) revert EmptyReason();
        if (_revocations[docHash].revokedAt != 0) revert CertificateAlreadyRevoked(docHash);
        _revocations[docHash] = Revocation({revokedBy: msg.sender, revokedAt: uint64(block.timestamp), reason: reason});
        emit CertificateRevoked(docHash, batchId, msg.sender, reason, uint64(block.timestamp));
    }

    // ------------------------------------------------------------------ Vérification (view : eth_call, sans gas)

    /// @notice Statut d'un diplôme émis individuellement.
    /// @return status   Unknown, Valid ou Revoked
    /// @return issuer   compte émetteur (0 si inconnu)
    /// @return issuedAt horodatage d'émission (0 si inconnu)
    /// @return revokedAt horodatage de révocation (0 si non révoqué)
    /// @return reason   motif de révocation ("" si non révoqué)
    function verifyCertificate(bytes32 docHash)
        external
        view
        returns (Status status, address issuer, uint64 issuedAt, uint64 revokedAt, string memory reason)
    {
        Certificate storage c = _certificates[docHash];
        if (c.issuedAt == 0) return (Status.Unknown, address(0), 0, 0, "");
        Revocation storage r = _revocations[docHash];
        if (r.revokedAt != 0) return (Status.Revoked, c.issuer, c.issuedAt, r.revokedAt, r.reason);
        return (Status.Valid, c.issuer, c.issuedAt, 0, "");
    }

    /// @notice Statut d'un diplôme émis par lot, à partir de sa preuve de Merkle.
    /// @dev Lot inconnu ou preuve incorrecte => Unknown.
    function verifyBatchCertificate(bytes32 batchId, bytes32 docHash, bytes32[] calldata proof)
        external
        view
        returns (Status status, address issuer, uint64 issuedAt, uint64 revokedAt, string memory reason)
    {
        Batch storage b = _batches[batchId];
        if (b.issuedAt == 0 || !MerkleProof.verifyCalldata(proof, b.merkleRoot, leafOf(docHash))) {
            return (Status.Unknown, address(0), 0, 0, "");
        }
        Revocation storage r = _revocations[docHash];
        if (r.revokedAt != 0) return (Status.Revoked, b.issuer, b.issuedAt, r.revokedAt, r.reason);
        return (Status.Valid, b.issuer, b.issuedAt, 0, "");
    }

    /// @notice Informations d'un lot (racine, émetteur, date, taille). issuedAt == 0 si le lot est inconnu.
    function getBatch(bytes32 batchId) external view returns (bytes32 merkleRoot, address issuer, uint64 issuedAt, uint32 size) {
        Batch storage b = _batches[batchId];
        return (b.merkleRoot, b.issuer, b.issuedAt, b.size);
    }

    /// @notice Feuille de Merkle associée à une empreinte SHA-256 (convention du projet).
    function leafOf(bytes32 docHash) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(docHash))));
    }
}
